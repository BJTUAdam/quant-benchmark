import { ArrowDown, CalendarDays, ChevronDown, Database, FlaskConical, Grid2X2 } from "lucide-react";
import { Batch, BatchEntry, points } from "./data";

export function BatchOverview({ batch, onInspect }: {
  batch: Batch;
  onInspect: (task: string, groupId: string) => void;
}) {
  const baseline = batch.groups.find((group) => group.id === "no-memory");
  const reference = new Map(baseline?.runs.map((run) => [run.task, run.return]));
  const rows = batch.groups.filter((group) => group.id !== "no-memory").map((group) => {
    const returns = new Map(group.runs.map((run) => [run.task, run.return]));
    const cells = batch.tasks.map((task) => {
      const value = returns.get(task);
      const baselineValue = reference.get(task);
      return value === undefined || baselineValue === undefined ? null : value - baselineValue;
    });
    return { group, cells };
  });
  const scale = Math.max(0.0001, ...rows.flatMap(({ cells }) => cells.map((value) => Math.abs(value ?? 0))));
  const stageCount = baseline?.runs[0]?.stages.length;
  const longestTaskId = Math.max(...batch.tasks.map((task) => task.length));
  const matrixMinWidth = batch.tasks.length > 10 || longestTaskId > 3
    ? 90 + batch.tasks.length * Math.max(23, longestTaskId * 7) : undefined;

  return (
    <div className="memory-hero">
      <div className="hero-copy">
        <div className="dataset-label"><Database size={15} aria-hidden="true" />{batch.dataset}</div>
        <h1>记忆评测榜单</h1>
        <p>在相同模型与量化任务下，比较接入记忆前后的策略表现。</p>
        <div className="hero-actions">
          <a href="#ranking-title" className="hero-link">查看框架对比<ArrowDown size={16} aria-hidden="true" /></a>
          <span>{batch.tasks.length} 道题{stageCount && ` / ${stageCount} 个正式阶段`}</span>
        </div>
      </div>
      <figure className="matrix">
        <figcaption className="matrix-heading">
          <span className="matrix-icon"><Grid2X2 size={17} aria-hidden="true" /></span>
          <div><strong>逐题收益差</strong><span>相对无记忆基线 · 百分点</span></div>
        </figcaption>
        <div className="matrix-scroll">
          <table style={{ minWidth: matrixMinWidth }}>
            <thead><tr>
              <th scope="col"><span className="sr-only">框架</span></th>
              {batch.tasks.map((task) => <th key={task} scope="col">{task}</th>)}
            </tr></thead>
            <tbody>
              {rows.map(({ group, cells }) => (
                <tr key={group.id}>
                  <th scope="row">{group.label}</th>
                  {cells.map((delta, index) => {
                    const task = batch.tasks[index];
                    if (delta === null) return <td key={task}><span className="matrix-missing">—</span></td>;
                    const sign = Math.abs(delta) < 1e-10 ? 0 : Math.sign(delta);
                    const color = sign > 0 ? "62, 222, 189" : "255, 155, 122";
                    const label = `${group.label} ${task}，收益差 ${points(delta)} 个百分点`;
                    return (
                      <td key={task}>
                        <button type="button"
                          className={sign > 0 ? "matrix-up" : sign < 0 ? "matrix-down" : "matrix-even"}
                          style={sign ? { backgroundColor: `rgba(${color}, ${0.17 + Math.abs(delta) / scale * 0.28})` } : undefined}
                          title={label} aria-label={`${label}，查看阶段轨迹`}
                          onClick={() => onInspect(task, group.id)}>
                          {sign > 0 ? "+" : sign < 0 ? "−" : "·"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="matrix-footer">
          <span className="matrix-up">+ 跑赢</span><span className="matrix-down">− 跑输</span>
          <span className="matrix-tip">点选格子查看轨迹</span>
        </div>
      </figure>
    </div>
  );
}

export function BatchPicker({ batches, batch, onChange }: {
  batches: BatchEntry[];
  batch: Batch | null;
  onChange: (id: string) => void;
}) {
  return (
    <section className="batch-controls" aria-labelledby="batch-label">
      <div className="batch-picker">
        <h2 id="batch-label">模型批次</h2>
        <div className="batch-options" role="group" aria-labelledby="batch-label">
          {batches.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === batch?.id}
              title={`${item.dataset} · ${item.id}`} onClick={() => onChange(item.id)}>
              <FlaskConical className="batch-icon" size={18} aria-hidden="true" />
              <span><strong>{item.model}</strong><small><CalendarDays size={12} aria-hidden="true" />{item.date}</small>
                {batches.some((other) => other.id !== item.id && other.model === item.model && other.date === item.date) &&
                  <small>{item.id}</small>}
              </span>
            </button>
          ))}
        </div>
      </div>
      {batch && <div className="batch-meta">
        <dl className="batch-facts" aria-label="当前批次规模">
          <div><dt>记忆条件</dt><dd>{batch.groups.length}</dd></div>
          <div><dt>完成轨迹</dt><dd>{batch.groups.reduce((count, group) => count + group.runs.length, 0)}</dd></div>
        </dl>
        <details className="batch-settings">
          <summary>运行设置<ChevronDown size={15} aria-hidden="true" /></summary>
          <dl>
            <div><dt>温度</dt><dd>{batch.temperature}</dd></div>
            <div><dt>执行 Agent 每阶段调用上限</dt><dd>{batch.maxCalls} 次</dd></div>
          </dl>
        </details>
      </div>}
    </section>
  );
}
