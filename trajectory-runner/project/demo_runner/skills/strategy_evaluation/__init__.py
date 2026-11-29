"""策略评估专项 Skill。"""
from __future__ import annotations

from skills._workflow import CoreWorkflowSkill, definition


def create(config: dict) -> CoreWorkflowSkill:
    if config:
        raise ValueError("strategy_evaluation Skill 不接受 config")
    schema = definition("strategy_evaluate", "在禁网 Docker 中分析已有研究输出，生成策略质量与风险评估；不得执行策略回测。",
        {"code": {"type": "string"}}, ("code",))
    attribution = definition("strategy_attribute_pnl", "读取最新已完成正式段的股票账户对账结果，"
        "返回段内与累计收益、FIFO 毛已实现盈亏、未实现盈亏变化、现金分红、费用和基准差异。", {}, ())
    routes = {
        "strategy_evaluate": ("run_research", lambda args: args),
        "strategy_attribute_pnl": ("formal_pnl", lambda args: args),
    }
    return CoreWorkflowSkill([schema, attribution], routes, """\
【策略评估 Skill】
正式股票阶段复盘先调用 strategy_attribute_pnl，依据 segment_result（段内）和 cumulative（累计）分别报告扣费净收益。
用毛已实现盈亏、未实现盈亏变化、现金分红和费用解释净盈亏。遇到不支持或对账失败时记录原因。
用 strategy_evaluate 对已保存的回测输出做收益、夏普、最大回撤、成本压力、区间和仓位归因分析；输入不足时必须明确说明 DSR、PBO 等统计量未计算，不能虚构结论。
多区间方向一致、且成本与参数扰动后仍成立，才可称为改善。不要因为单一指标更高而忽略回撤、交易成本、样本量或失败区间；如实把风险、限制和是否值得修改策略写入 RESEARCH.md。""")
