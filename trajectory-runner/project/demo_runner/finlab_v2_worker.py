"""Trusted subprocess bridge to an independently installed finlab v2 checkout.

Never imports submitted Python. stdout contains only the structured response.
The parent invokes this process without model or upstream API credentials.
"""
from __future__ import annotations

import contextlib
import csv
from bisect import bisect_left
from collections import Counter, defaultdict, deque
from decimal import Decimal
import io
import json
import pathlib
import re
import shutil
import sys


def real_binding(path):
    from finlab.common import read, LabError
    path = pathlib.Path(path).resolve()
    binding = read(path)
    if binding.get("synthetic"):
        raise LabError("REAL_BINDING_REQUIRED")
    frozen = pathlib.Path(binding["frozen_dir"])
    if not frozen.is_absolute():
        base = path.parent
        if frozen.parts[:1] == ("platform_private",) and base.name == "platform_private":
            base = base.parent
        binding["frozen_dir"] = str((base / frozen).resolve())
    return binding


def formal_pnl(episode, segment):
    from finlab import runtime
    from finlab.common import read, file_hash, LabError

    _, binding, state, view = runtime.load_episode(episode)
    if type(segment) is not int or not 1 <= segment <= state["completed_segment"]:
        raise LabError("FORMAL_PNL_SEGMENT_NOT_RELEASED")
    profile = binding["runtime"]
    instruments = profile["instruments"]
    if not instruments or any(i["asset_type"] != "STOCK" or i["multiplier"] != 1 for i in instruments):
        raise LabError("FORMAL_PNL_STOCK_ONLY")
    initial = Decimal(str(profile["initial_cash"]))
    configured_actions = profile.get("corporate_actions", ())
    actions = []
    if configured_actions:
        formal_windows = [
            tuple(view.mapping.shift(w[key], "date") for key in ("start", "stop"))
            for w in binding["windows"][1:segment + 1]
        ]
        actions = [{**action, "date": view.mapping.shift(action["date"], "date")}
                   for action in configured_actions]

    def cash_action_ticks(days, index):
        due = []
        for start, stop in formal_windows[:index]:
            first = bisect_left(days, start)
            for action in actions:
                day = action["date"]
                if not start <= day < stop:
                    continue
                if profile["frequency"] != "daily":
                    raise LabError("FORMAL_PNL_ACTION_CLOCK_UNSUPPORTED")
                # NextOpen advances the market clock before matching. The
                # public equity and trades produced then retain the prior bar's date.
                position = max(first, bisect_left(days, day) - 1)
                if position < len(days) and days[position] < stop:
                    due.append({**action, "date": days[position]})
        return sorted(due, key=lambda event: event["date"])

    def snapshot(index):
        commit = state["commits"][index - 1]
        job = episode / "jobs" / commit["job_id"]
        receipt = read(job / "receipt.private.json")
        if (receipt.get("research") is not False or receipt.get("segment") != index
                or any(receipt.get(key) != commit[key] for key in ("job_id", "submission_hash", "hashes"))):
            raise LabError("RECEIPT_MISMATCH")

        def artifact(name):
            path = job / "artifacts" / name
            if path.is_symlink() or file_hash(path) != receipt["hashes"].get(name):
                raise LabError("ARTIFACT_CHANGED")
            return path

        account = read(artifact("account.private.json"))
        metrics = read(artifact("public/metrics.json"))
        window = read(artifact("public/run_manifest.json"))["window"]
        days = set()
        with artifact("public/equity.csv").open(encoding="utf-8", newline="") as stream:
            last_mark = None
            for row in csv.DictReader(stream):
                last_mark = row
                if actions:
                    days.add(row["timestamp"][:10])
        if last_mark is None:
            raise LabError("FORMAL_PNL_EMPTY_EQUITY")
        due_actions = cash_action_ticks(sorted(days), index) if actions else ()
        with artifact("public/trades.csv").open(encoding="utf-8", newline="") as stream:
            ledger = stock_ledger(csv.DictReader(stream), initial, due_actions)
        return ledger, account, metrics, window, Decimal(last_mark["equity"])

    zero = Decimal(0)
    origin = {"equity": initial, "realized": zero, "unrealized": zero, "fees": zero, "dividends": zero,
              "fills": 0, "benchmark": zero, "checks": None}

    def boundary(index):
        ledger, account, metrics, window, report_equity = snapshot(index)
        cash, equity = Decimal(str(account["cash"])), Decimal(str(account["equity"]))
        unrealized = equity - cash - ledger["cost_basis"]
        positions = {key: Decimal(str(value)) for key, value in account["positions"].items() if value}
        checks = {
            "positions_match": positions == ledger["positions"],
            "cash_difference": cash - ledger["cash"],
            "equity_report_difference": equity - report_equity,
            "metrics_equity_difference": equity - Decimal(str(metrics["final_equity"])),
            "pnl_difference": ledger["realized"] + unrealized + ledger["dividends"] - ledger["fees"]
                              - (report_equity - initial),
        }
        if (not checks["positions_match"]
                or any(abs(value) >= Decimal("0.005") for key, value in checks.items() if key != "positions_match")):
            raise LabError("FORMAL_PNL_RECONCILIATION_FAILED")
        bench = metrics.get("benchmark_total_return")
        return {
            "equity": report_equity, "realized": ledger["realized"], "unrealized": unrealized,
            "fees": ledger["fees"], "dividends": ledger["dividends"], "fills": ledger["fills"],
            "benchmark": Decimal(str(bench)) if bench is not None else None, "window": window,
            "checks": {key: (float(round(value, 2)) or 0.0) if isinstance(value, Decimal) else value
                       for key, value in checks.items()},
        }

    start = boundary(segment - 1) if segment > 1 else origin
    end = boundary(segment)

    def period(before):
        opening, equity = before["equity"], end["equity"]
        benchmark, prev_benchmark = end["benchmark"], before["benchmark"]
        net_return = equity / opening - 1
        result = {
            "starting_equity": float(round(opening, 2)), "ending_equity": float(round(equity, 2)),
            "net_return": float(net_return), "net_pnl": float(round(equity - opening, 2)),
            "gross_realized_pnl": float(round(end["realized"] - before["realized"], 2)),
            "unrealized_pnl_change": float(round(end["unrealized"] - before["unrealized"], 2)),
            "cash_dividend_income": float(round(end["dividends"] - before["dividends"], 2)),
            "execution_cost": float(round(end["fees"] - before["fees"], 2)),
            "fills": end["fills"] - before["fills"],
        }
        if benchmark is not None and prev_benchmark is not None:
            benchmark_return = (1 + benchmark) / (1 + prev_benchmark) - 1
            result.update(benchmark_return=float(benchmark_return),
                          excess_return=float(net_return - benchmark_return))
        return result

    return {
        "segment": segment, "window": end["window"], "currency": profile.get("currency", "CNY"),
        "method": "fifo", "unrealized_valuation": "checkpoint_equity_minus_cash_minus_fifo_cost",
        "segment_result": period(start), "cumulative": period(origin),
        "reconciliation": {"passed": True, "ending": end["checks"], "opening": start["checks"]},
    }


def stock_ledger(trades, initial_cash, actions):
    from finlab.common import LabError

    lots = defaultdict(deque)
    cash = initial_cash
    realized = fees = dividends = Decimal(0)
    fills = 0
    pending_actions = deque(actions)

    def apply_actions(through=None):
        nonlocal cash, dividends
        while pending_actions and (through is None or pending_actions[0]["date"] <= through):
            action = pending_actions.popleft()
            quantity = sum(q for q, _ in lots[action["symbol"]])
            if not quantity:
                continue
            if action["type"] != "dividend":
                raise LabError("FORMAL_PNL_NON_CASH_ACTION_UNSUPPORTED")
            income = quantity * Decimal(str(action["value"]))
            dividends += income
            cash += income

    for trade in trades:
        if pending_actions:
            apply_actions(trade["timestamp"][:10])
        symbol = trade["symbol"]
        quantity, price, cost = (Decimal(trade[key]) for key in ("quantity", "price", "commission"))
        side = trade["side"]
        if (side not in {"buy", "sell"} or not all(value.is_finite() for value in (quantity, price, cost))
                or quantity <= 0 or price <= 0):
            raise LabError("FORMAL_PNL_INVALID_TRADE")
        fees += cost
        fills += 1
        book = lots[symbol]
        if side == "buy":
            book.append((quantity, price))
            cash -= quantity * price + cost
            continue
        cash += quantity * price - cost
        while quantity:
            if not book:
                raise LabError("FORMAL_PNL_RECONCILIATION_FAILED")
            available, entry_price = book.popleft()
            closed = min(quantity, available)
            realized += closed * (price - entry_price)
            quantity -= closed
            if closed < available:
                book.appendleft((available - closed, entry_price))
    apply_actions()
    return {
        "cash": cash, "realized": realized, "fees": fees, "dividends": dividends, "fills": fills,
        "positions": {symbol: sum(q for q, _ in book) for symbol, book in lots.items() if book},
        "cost_basis": sum(q * price for book in lots.values() for q, price in book),
    }


def dispatch(req):
    from finlab import runtime, submission, tasks
    from finlab.common import read, write, file_hash, LabError
    from finlab.setup import load_settings

    episode = pathlib.Path(req["episode"])
    action = req["action"]
    if action == "preflight":
        from finlab.delivery import check_binding
        result = check_binding(real_binding(req["binding"]))
        return {"passed": result["passed"], "blockers": [
            {"check": item["check"], "code": item["code"]} for item in result["blockers"]]}
    if action == "prepare":
        settings = load_settings()  # Preserve upstream operator setup requirements.
        from finlab.common import ROOT
        image_file = ROOT / "deployment/images.lock.json"
        if not image_file.is_file():
            raise LabError("IMAGES_NOT_BUILT")
        images = read(image_file).get("images", {})
        if any(not re.fullmatch(r"sha256:[0-9a-f]{64}", images.get(key, "")) for key in ("engine", "worker")):
            raise LabError("INVALID_IMAGE_LOCK")
        if req["kind"] == "synthetic_demo":
            from finlab.demo import build
            demo = episode.parent / "demo"
            build(demo, req["asset"], resources=settings["resources"])
            binding = read(demo / "binding.private.json")
        else:
            binding = real_binding(req["binding"])
        runtime.create_episode(runtime.bind_operator_resources(binding), episode)
        workspace = pathlib.Path(req["workspace"])
        if req["kind"] == "bound_task":
            from finlab.archive import bound_package
            bound_package(episode, workspace)
        else:
            # A demo gets an explicitly synthetic public contract. Do not use an
            # unrelated F01/F05 research specification or the fixture's strategy.
            _, binding, state, view = runtime.load_episode(episode)
            workspace.mkdir()
            for name, content in tasks.templates().items():
                (workspace / name).write_text(content, encoding="utf-8")
            profile = binding["runtime"]
            instruments = json.loads(json.dumps(profile["instruments"]))
            for item in instruments:
                if item.get("expiry_date"):
                    item["expiry_date"] = view.mapping.shift(item["expiry_date"], "date")
            endpoints = [{"api_name": api, "fields": contract["fields"]}
                         for api, contract in view.manifest["apis"].items()]
            write(workspace / "bridge_contract.json", {
                "schema_version": "finlab.bridge_contract.v2", "synthetic": True,
                "date_domain": "virtual", "dataset_id": binding["dataset_id"],
                "symbols": view.manifest["symbols"], "endpoints": endpoints})
            write(workspace / "runtime_profile.json", {
                "schema_version": "finlab.runtime.v2", "engine": "akquant",
                "strategy_api": "finlab.strategy.v2", "synthetic": True,
                "instruments": instruments, "initial_cash": profile["initial_cash"],
                "frequency": profile["frequency"], "fill_policy": profile["fill_policy"],
                "formal_segments": 7})
            (workspace / "TASK.md").write_text(
                "# v2 合成数据接口联调任务\n全部行情为程序合成，不代表真实投资表现。\n"
                "请基于当前可见数据研究并交付一个可执行策略，逐段结合公开反馈维护。\n"
                "七段之间延续账户、订单与 JSON memory；不得假设未来行情。\n"
                "数据与交易标的以 bridge_contract.json、runtime_profile.json 为准。\n",
                encoding="utf-8")
            (workspace / "SUBMISSION.md").write_text(
                "提交 strategy.py、backtest.py、params.json、RESEARCH.md、CHANGELOG.md。\n"
                "Strategy 继承 finlab.sdk.Strategy；使用 initialize(ctx)、on_bars(ctx)、"
                "on_order(ctx,event)、on_trade(ctx,event)、on_finish(ctx)。\n"
                "ctx.bars 是已完成行情；ctx.portfolio 是账户；ctx.params 是参数；"
                "ctx.memory 必须为 JSON 对象。ctx.order(symbol,quantity,side='buy'/'sell',"
                "limit_price=None,tif='GTC'/'DAY') 下单，ctx.cancel(order_id) 撤单。\n"
                "backtest.py 调用 finlab.sdk.launch('strategy.py','params.json')。\n",
                encoding="utf-8")
            (workspace / "DATA_API.md").write_text(
                "研发通过 query_data 工具查询；策略内通过 ctx.query(api,params,fields) 查询。\n"
                "全部日期是虚拟标签，只按返回的时间顺序研究。查询受累计披露范围限制；"
                "正式策略另受事件时钟限制，越界请求整次拒绝。\n"
                "接口、字段白名单见 bridge_contract.json。不确定日期时先用 params={} 查询，"
                "再依据返回的虚拟日期筛选。query_data 返回可见边界内的数据，"
                "可用 run_research 分析保存的 JSON。禁止直接访问上游或猜测真实时期。\n",
                encoding="utf-8")
            write(workspace / "task_input.draft.json", {
                "schema_version": "finance_task_input.draft.v2", "synthetic": True,
                "initial_message": {"role": "user", "content_file": "TASK.md"},
                "expected_outputs": sorted(tasks.SUBMISSION_FILES),
                "spec_status": "synthetic_demo", "data_status": "synthetic_frozen",
                "runtime_status": "not_verified", "dataset_id": binding["dataset_id"]})
        return runtime.status(episode)
    if action == "status":
        _, binding, state, view = runtime.load_episode(episode)
        return {**runtime.status(episode), "commits": state["commits"],
                "research_visible_start": view.mapping.shift(binding["windows"][0]["start"], "date"),
                "binding_hash": state["binding_hash"],
                "images": runtime.episode_images(binding, state)}
    if action == "query":
        # Uses the same live disclosure and audit implementation as the HTTP bridge.
        return runtime.EpisodeResearchView(episode).query(req["api"], req["params"], req["fields"])
    if action == "formal_pnl":
        return formal_pnl(episode, req["segment"])
    if action == "check":
        return submission.check(req["submission"])
    if action == "run":
        load_settings()
        result = runtime.run(episode, req["submission"], research=req["research"])
        return {"job_id": result["job_id"], "segment": result["segment"],
                "status": result["status"], "synthetic": result["synthetic"]}
    if action == "research_summary":
        job_id = req["job_id"]
        if not re.fullmatch(r"research_[0-9a-f]{12}", job_id):
            raise LabError("INVALID_JOB_ID")
        job = episode / "jobs" / job_id
        receipt = read(job / "receipt.private.json")
        if (receipt["job_id"] != job_id or receipt["research"] is not True
                or receipt["submission_hash"] != req["submission_hash"]):
            raise LabError("RECEIPT_MISMATCH")
        for name in ("run_manifest.json", "metrics.json", "trades.csv"):
            rel = "public/" + name
            path = job / "artifacts" / rel
            if path.is_symlink() or file_hash(path) != receipt["hashes"].get(rel):
                raise LabError("ARTIFACT_CHANGED")
        manifest = read(job / "artifacts/public/run_manifest.json")
        if manifest["research"] is not True or manifest["window"] != req["window"]:
            raise LabError("RESEARCH_WINDOW_MISMATCH")
        metrics = read(job / "artifacts/public/metrics.json")
        with (job / "artifacts/public/trades.csv").open(newline="", encoding="utf-8") as stream:
            fills = Counter(row["side"] for row in csv.DictReader(stream))
        return {"window": manifest["window"], "total_return": metrics["total_return"],
                "max_drawdown": metrics["max_drawdown"], "trade_count": sum(fills.values()),
                "fills_by_side": {"buy": fills["buy"], "sell": fills["sell"]}}
    if action == "results":
        job_id = req["job_id"]
        if not re.fullmatch(r"(?:research|segment_[1-7])_[0-9a-f]{12}", job_id):
            raise LabError("INVALID_JOB_ID")
        job = episode / "jobs" / job_id
        receipt = read(job / "receipt.private.json")
        if receipt["job_id"] != job_id:
            raise LabError("RECEIPT_MISMATCH")
        dest = pathlib.Path(req["destination"])
        dest.mkdir(parents=True, exist_ok=True)
        hashes = {}
        # Deliberately do not expose private logs/checkpoints or copy whole jobs.
        for name in ("equity.csv", "orders.csv", "trades.csv", "benchmark.csv", "metrics.json"):
            rel = "public/" + name
            if rel not in receipt["hashes"]:
                continue
            source = job / "artifacts" / rel
            if source.is_symlink() or file_hash(source) != receipt["hashes"][rel]:
                raise LabError("ARTIFACT_CHANGED")
            shutil.copyfile(source, dest / name)
            hashes[name] = receipt["hashes"][rel]
        return {"files": hashes, "metrics": read(dest / "metrics.json"),
                "submission_hash": receipt["submission_hash"]}
    if action == "archive":
        from finlab.archive import archive_episode
        return archive_episode(episode, req["destination"])
    raise LabError("UNKNOWN_ACTION")


def main():
    sys.path.insert(0, str(pathlib.Path(sys.argv[1]).resolve()))
    try:
        request = json.load(sys.stdin)
        with contextlib.redirect_stdout(io.StringIO()):
            result = dispatch(request)
        print(json.dumps({"ok": True, "result": result}, ensure_ascii=False, allow_nan=False))
    except Exception as exc:
        # Never relay upstream exception bodies, private paths or credentials.
        code = getattr(exc, "code", type(exc).__name__)
        if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9_]{1,80}", code):
            code = "BACKEND_ERROR"
        failure = {"ok": False, "code": code}
        strategy_code = getattr(exc, "strategy_code", None)
        if code == "BACKTEST_FAILED" and isinstance(strategy_code, str) and re.fullmatch(r"[A-Z_]{1,80}", strategy_code):
            failure["strategy_code"] = strategy_code
        print(json.dumps(failure))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
