"""A held-stock drawdown scenario, executed only in the isolated research container."""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path
from types import ModuleType

import pandas as pd


def history(symbol):
    rows = []
    day = date(2400, 1, 3)
    for index in range(212):
        while day.weekday() >= 5:
            day += timedelta(days=1)
        price = 20.0 if index < 200 else round(20 * 0.94 ** (index - 199), 2)
        rows.append({"ts_code": symbol, "trade_date": day.strftime("%Y%m%d"),
                     "open": price, "high": price + 0.04, "low": price - 0.04,
                     "close": price, "vol": 100_000, "amount": price * 10_000})
        day += timedelta(days=1)
    return rows


def query_market(rows, api, fields="", **params):
    start = str(params.get("start_date") or "").replace("-", "")
    stop = str(params.get("trade_date") or params.get("end_date") or "99999999").replace("-", "")
    requested = str(params.get("ts_code") or rows[0]["ts_code"])
    records = []
    for row in reversed(rows):
        day = row["trade_date"]
        if not start <= day <= stop or (params.get("trade_date") and day != stop):
            continue
        if api == "index_daily":
            records.append({**row, "ts_code": requested, "close": row["close"] * 200})
        elif api in {"daily", "stk_limit", "adj_factor", "daily_basic", "trade_cal"}:
            records.append({**row, "adj_factor": 1.0, "up_limit": round(row["close"] * 1.1, 2),
                            "down_limit": round(row["close"] * 0.9, 2),
                            "cal_date": day, "is_open": 1, "exchange": "SZSE"})
    offset = int(params.get("offset") or 0)
    limit = int(params.get("limit") or len(records))
    frame = pd.DataFrame(records[offset:offset + limit])
    return frame.reindex(columns=fields.split(",")) if fields else frame


def exercise_exit(strategy_type, context_type, params, symbol, lot_size):
    rows = history(symbol)

    def replay(available):
        strategy = strategy_type()
        memory = {}
        quantity = 4 * lot_size
        for index in range(199, len(rows)):
            raw = rows[index]["trade_date"]
            now = f"{raw[:4]}-{raw[4:6]}-{raw[6:]}T16:00:00+08:00"
            bar = {**rows[index], "volume": rows[index]["vol"] * 100, "now": now}
            event = {"now": now, "bars": {symbol: bar}, "portfolio": {
                "cash": 0.0, "equity": quantity * bar["close"],
                "positions": {symbol: quantity}, "available_positions": {symbol: available},
                "open_orders": [],
            }}
            ctx = context_type(event, params, memory)
            ctx.query = lambda api, fields="", **kwargs: query_market(rows[:index + 1], api, fields, **kwargs)
            if index == 199:
                strategy.initialize(ctx)
                strategy.on_trade(ctx, {"symbol": symbol, "quantity": quantity, "price": bar["close"],
                                        "side": "OrderSide.Buy", "now": now})
            strategy.on_bars(ctx)
            memory = ctx.memory
            sell_orders = [o for o in ctx.orders if o.get("side") == "sell"]
            if any(o.get("symbol") != symbol for o in sell_orders):
                return "oversell"
            sells = [o["quantity"] for o in sell_orders]
            if any(not isinstance(q, (int, float)) or isinstance(q, bool)
                   or not math.isfinite(q) or q <= 0 or q % lot_size for q in sells):
                return "oversell"
            if sum(sells) > available:
                return "oversell"
            if sells:
                return "passed"
        return "no_exit"

    if replay(0) != "no_exit":
        return "oversell"
    return replay(2 * lot_size)


def main():
    # The SDK is the same public source provided to the strategy in this episode.
    package = ModuleType("finlab")
    package.__path__ = []
    common = ModuleType("finlab.common")
    common.LabError = RuntimeError
    common.canonical = json.dumps
    common.callback_failure = lambda exc: {"error_code": "STRATEGY_CALLBACK_FAILED"}
    sdk = ModuleType("finlab.sdk")
    sys.modules.update({"finlab": package, "finlab.common": common, "finlab.sdk": sdk})
    exec(compile(Path("sdk_reference.txt").read_text(encoding="utf-8"), "finlab.sdk", "exec"),
         sdk.__dict__)
    spec = importlib.util.spec_from_file_location("submitted_strategy", "strategy.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    params = json.loads(Path("params.json").read_text(encoding="utf-8-sig"))
    instrument = json.loads(Path("exit_instrument.json").read_text(encoding="utf-8"))
    print(exercise_exit(module.Strategy, sdk.Context, params, instrument["symbol"], instrument["lot_size"]))


if __name__ == "__main__":
    main()
